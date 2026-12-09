/**
 * Background context: the Chromium service worker (RFC 008). It holds no keys
 * or secrets. It runs the authorization flow (offscreen documents can't call
 * chrome.identity), relays to the key holder, fills pages, and runs auto-lock. Chromium can
 * stop it at any time, so listeners are registered at the top level and no
 * state lives in module variables.
 */
import { currentPage, fillTab } from "./fill/fill-tab.ts";
import {
  type BackgroundRequest,
  type Credential,
  type FillTarget,
  type KeyHolderRequest,
  type MessageListener,
  type VaultStatus,
  addMessageListener,
  type PageSuggestions,
  isBackgroundRequest,
  isCredential,
  isReply,
  isString,
  isSuggestions,
  isTrustedSender,
  isVaultStatus,
  replyValue,
  settle,
} from "./messages.ts";

/** The fixed auto-lock idle period, in seconds (RFC 003, BEX-03). */
const AUTO_LOCK_IDLE_SECONDS = 15 * 60;

const OFFSCREEN_PATH = "offscreen.html";

const ensureKeyHolder = async (): Promise<void> => {
  if (await chrome.offscreen.hasDocument()) {
    return;
  }
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: [chrome.offscreen.Reason.WORKERS],
    justification: "Holds the unlocked vault keys and derives keys in a worker.",
  });
};

const askKeyHolder = async <T>(
  request: KeyHolderRequest,
  isValue: (value: unknown) => value is T,
): Promise<T> => {
  await ensureKeyHolder();
  const reply: unknown = await chrome.runtime.sendMessage(request);
  if (!isReply(reply)) {
    throw new Error("No reply from the key holder");
  }
  return replyValue(reply, isValue);
};

/** Locking closes the key holder, which drops every key from memory. */
const lock = async (): Promise<void> => {
  if (await chrome.offscreen.hasDocument()) {
    await chrome.offscreen.closeDocument();
  }
};

const signIn = async (identifier: string): Promise<VaultStatus> => {
  const url = await askKeyHolder(
    { target: "keyHolder", type: "beginSignIn", identifier },
    isString,
  );
  const redirectUrl = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
  if (redirectUrl === undefined) {
    throw new Error("Sign-in was cancelled");
  }
  return askKeyHolder({ target: "keyHolder", type: "finishSignIn", redirectUrl }, isVaultStatus);
};

const pageSuggestions = async (): Promise<PageSuggestions | undefined> => {
  const page = await currentPage();
  if (page === undefined) {
    return undefined;
  }
  const suggestions = await askKeyHolder(
    { target: "keyHolder", type: "suggestions", url: page.url },
    isSuggestions,
  );
  return { page, suggestions };
};

const fill = (secret: string, page: FillTarget): Promise<void> =>
  fillTab(page, (url): Promise<Credential> =>
    askKeyHolder({ target: "keyHolder", type: "credentialForFill", secret, url }, isCredential),
  );

const handle = async (
  request: BackgroundRequest,
): Promise<VaultStatus | PageSuggestions | undefined> => {
  switch (request.type) {
    case "pageSuggestions": {
      return pageSuggestions();
    }
    case "fill": {
      await fill(request.secret, request.page);
      return undefined;
    }
    case "signIn": {
      return signIn(request.identifier);
    }
    case "status": {
      return askKeyHolder({ target: "keyHolder", type: "status" }, isVaultStatus);
    }
    case "lock": {
      await lock();
    }
  }
  return undefined;
};

const openPopup = async (): Promise<void> => {
  try {
    await chrome.action.openPopup();
  } catch {
    // Some browsers can't open the popup from a shortcut; the user clicks the icon.
  }
};

/**
 * The fill shortcut (RFC 008): fills directly only when exactly one login
 * matches the page's exact origin; otherwise the popup lets the user choose.
 */
const fillFromShortcut = async (): Promise<void> => {
  const status = await askKeyHolder({ target: "keyHolder", type: "status" }, isVaultStatus);
  const found = status.unlocked ? await pageSuggestions() : undefined;
  const exact = found?.suggestions.filter((suggestion) => suggestion.match === "exact") ?? [];
  const [only] = exact;
  if (found === undefined || exact.length !== 1 || only === undefined) {
    await openPopup();
    return;
  }
  await fill(only.secret, found.page);
};

chrome.commands.onCommand.addListener((command) => {
  if (command === "fill-login") {
    fillFromShortcut().catch(openPopup);
  }
});

/** Sync interval while unlocked (RFC 005): fixed, not a setting (UX-01). */
const SYNC_MINUTES = 5;
const SYNC_ALARM = "sync";

/** Asks the key holder to sync, if it exists; never creates it. */
const syncIfUnlocked = async (): Promise<void> => {
  try {
    if (await chrome.offscreen.hasDocument()) {
      await chrome.runtime.sendMessage({ target: "keyHolder", type: "sync" });
    }
  } catch {
    // Locked, or the key holder is closing: nothing to sync.
  }
};

void chrome.alarms.create(SYNC_ALARM, { periodInMinutes: SYNC_MINUTES });
chrome.alarms.onAlarm.addListener((alarm: Readonly<chrome.alarms.Alarm>) => {
  if (alarm.name === SYNC_ALARM) {
    void syncIfUnlocked();
  }
});

chrome.idle.setDetectionInterval(AUTO_LOCK_IDLE_SECONDS);
chrome.idle.onStateChanged.addListener((idleState) => {
  if (idleState !== "active") {
    void lock();
  }
});

const onMessage: MessageListener = (message, sender, sendResponse) => {
  if (!isBackgroundRequest(message)) {
    return false;
  }
  if (!isTrustedSender(sender, ["popup.html"])) {
    sendResponse({ ok: false, error: "Untrusted sender" });
    return false;
  }
  void settle(handle(message)).then(sendResponse);
  return true;
};
addMessageListener(onMessage);
