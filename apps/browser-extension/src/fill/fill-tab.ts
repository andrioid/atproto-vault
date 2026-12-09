/**
 * Filling, as the service worker runs it (RFC 008, BEX-01, SEC-07). The
 * extension has no standing access to sites: `activeTab` grants it the
 * current tab when the user clicks the toolbar icon or presses the shortcut.
 */
import type { Credential, FillTarget } from "../messages.ts";
import { type FillOutcome, fillPage } from "./fill-page.ts";

const FILLABLE_PAGE = /^https?:\/\//u;

/**
 * The active tab of the last focused browser window, with its URL as the
 * browser reports it. Undefined if there is no web page there, or the
 * extension has no access to it.
 */
export const currentPage = async (): Promise<FillTarget | undefined> => {
  const window = await chrome.windows.getLastFocused({ windowTypes: ["normal"], populate: true });
  let tab: chrome.tabs.Tab | undefined;
  for (const candidate of window.tabs ?? []) {
    if (candidate.active) {
      tab = candidate;
    }
  }
  if (tab?.id === undefined || tab.url === undefined || !FILLABLE_PAGE.test(tab.url)) {
    return undefined;
  }
  return { tabId: tab.id, url: tab.url };
};

const isFillOutcome = (value: unknown): value is FillOutcome =>
  value === "filled" || value === "no-fields" || value === "changed" || value === "opaque";

const outcomeError: Readonly<Record<Exclude<FillOutcome, "filled">, string>> = {
  "no-fields": "No login form found on this page",
  changed: "The page changed; try again",
  opaque: "This page can't be filled",
};

/** Finds the top frame's current document, checking it shows `page.url`. */
const probe = async (page: FillTarget): Promise<string> => {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId: page.tabId, frameIds: [0] },
    func: () => location.href,
  });
  if (result?.result !== page.url) {
    throw new Error(outcomeError.changed);
  }
  return result.documentId;
};

/**
 * Fills a login into `page`. `credential` is fetched only after the target
 * is checked, and injected into exactly the document that was checked.
 */
export const fillTab = async (
  page: FillTarget,
  credential: (url: string) => Promise<Credential>,
): Promise<void> => {
  const current = await currentPage();
  if (current?.tabId !== page.tabId || current.url !== page.url) {
    throw new Error(outcomeError.changed);
  }
  const documentId = await probe(page);
  const { username, password } = await credential(page.url);
  const [result] = await chrome.scripting.executeScript({
    target: { tabId: page.tabId, documentIds: [documentId] },
    func: fillPage,
    args: [username, password, page.url],
  });
  const outcome: unknown = result?.result;
  if (!isFillOutcome(outcome)) {
    throw new Error(outcomeError.changed);
  }
  if (outcome !== "filled") {
    throw new Error(outcomeError[outcome]);
  }
};
