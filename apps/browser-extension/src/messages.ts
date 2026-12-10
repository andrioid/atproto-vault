import type { Login, LoginEntry, LoginParent, Suggestion, VaultStatus } from "./ui/vault-client.ts";

export type { VaultStatus } from "./ui/vault-client.ts";

/**
 * Messages between the extension's contexts, and the sender checks from
 * RFC 008. `runtime.sendMessage` reaches every extension context, so each
 * message names its target and every listener checks the sender.
 */

export type KeyHolderRequest =
  | { readonly target: "keyHolder"; readonly type: "status" }
  | {
      readonly target: "keyHolder";
      readonly type: "beginSignIn";
      readonly identifier: string;
    }
  | { readonly target: "keyHolder"; readonly type: "finishSignIn"; readonly redirectUrl: string }
  | { readonly target: "keyHolder"; readonly type: "createAccount"; readonly password: string }
  | {
      readonly target: "keyHolder";
      readonly type: "unlock";
      readonly password: string;
      readonly secretKey: string | undefined;
    }
  | { readonly target: "keyHolder"; readonly type: "listLogins" }
  | { readonly target: "keyHolder"; readonly type: "sync" }
  | { readonly target: "keyHolder"; readonly type: "suggestions"; readonly url: string }
  | {
      readonly target: "keyHolder";
      readonly type: "credentialForFill";
      readonly secret: string;
      readonly url: string;
    }
  | {
      readonly target: "keyHolder";
      readonly type: "saveLogin";
      readonly login: Login;
      readonly parent: LoginParent | undefined;
    }
  | { readonly target: "keyHolder"; readonly type: "deleteLogin"; readonly parent: LoginParent };

export type BackgroundRequest =
  | { readonly target: "background"; readonly type: "signIn"; readonly identifier: string }
  | { readonly target: "background"; readonly type: "pageSuggestions" }
  | {
      readonly target: "background";
      readonly type: "fill";
      readonly secret: string;
      readonly page: FillTarget;
    }
  | { readonly target: "background"; readonly type: "status" }
  | { readonly target: "background"; readonly type: "lock" };

/** The tab a fill targets, and the URL it showed when the user chose. */
export interface FillTarget {
  readonly tabId: number;
  readonly url: string;
}

/** What the popup shows for the current page. */
export interface PageSuggestions {
  readonly page: FillTarget;
  readonly suggestions: readonly Suggestion[];
}

/** Username and password for one fill. Only the service worker receives it. */
export interface Credential {
  readonly username: string;
  readonly password: string;
}

export type Reply<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

/** The parts of a message's sender that the sender checks read. */
export type SenderInfo = Readonly<
  Pick<chrome.runtime.MessageSender, "id" | "origin" | "frameId" | "url">
>;

/**
 * A `runtime.onMessage` listener. It returns `true` to keep `sendResponse`
 * open for an asynchronous reply, as Chrome requires.
 */
export type MessageListener = (
  message: unknown,
  sender: SenderInfo,
  sendResponse: (reply: Reply<unknown>) => void,
) => boolean;

/**
 * Registers a `runtime.onMessage` listener. @types/chrome types listeners as
 * returning void, but Chrome reads a returned `true` as "the reply comes
 * asynchronously", so the listener is passed as Chrome's type here, once.
 */
export const addMessageListener = (listener: MessageListener): void => {
  chrome.runtime.onMessage.addListener(
    listener as Parameters<typeof chrome.runtime.onMessage.addListener>[0],
  );
};

/** Message types the key holder accepts only from the service worker. */
export const BACKGROUND_ONLY = new Set([
  "beginSignIn",
  "finishSignIn",
  "suggestions",
  "credentialForFill",
  "sync",
]);

/**
 * Checks a sender against an exact allowlist of extension pages (RFC 008):
 * own extension ID and origin, a listed URL, and top-level frame only, since
 * any website can embed a web-accessible extension page in an iframe.
 */
export const isTrustedSender = (sender: SenderInfo, allowedPaths: readonly string[]): boolean =>
  sender.id === chrome.runtime.id &&
  // Chromium sets no origin for the service worker; the exact URL match
  // below already pins the extension's own origin.
  (sender.origin === undefined || sender.origin === new URL(chrome.runtime.getURL("")).origin) &&
  (sender.frameId === undefined || sender.frameId === 0) &&
  allowedPaths.some((path) => sender.url === chrome.runtime.getURL(path));

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export const isKeyHolderRequest = (value: unknown): value is KeyHolderRequest =>
  isObject(value) && value["target"] === "keyHolder" && typeof value["type"] === "string";

export const isBackgroundRequest = (value: unknown): value is BackgroundRequest =>
  isObject(value) && value["target"] === "background" && typeof value["type"] === "string";

export const isReply = (value: unknown): value is Reply<unknown> =>
  isObject(value) && "ok" in value;

/** Unwraps a successful reply whose value `isValue` accepts. */
export const replyValue = <T>(
  reply: Reply<unknown>,
  isValue: (value: unknown) => value is T,
): T => {
  if (!reply.ok) {
    throw new Error(reply.error);
  }
  if (!isValue(reply.value)) {
    throw new Error("Unexpected reply");
  }
  return reply.value;
};

// Reply values. Message passing drops undefined properties, so a missing
// property reads as undefined.

const isSyncStatus = (value: unknown): boolean =>
  isObject(value) &&
  typeof value["online"] === "boolean" &&
  typeof value["unsynced"] === "number" &&
  (value["warning"] === undefined || typeof value["warning"] === "string");

export const isVaultStatus = (value: unknown): value is VaultStatus =>
  isObject(value) &&
  (value["did"] === undefined || typeof value["did"] === "string") &&
  typeof value["signedIn"] === "boolean" &&
  typeof value["hasAccount"] === "boolean" &&
  typeof value["hasSecretKey"] === "boolean" &&
  typeof value["unlocked"] === "boolean" &&
  (value["sync"] === undefined || isSyncStatus(value["sync"]));

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

export const isLogin = (value: unknown): value is Login =>
  isObject(value) &&
  typeof value["title"] === "string" &&
  typeof value["username"] === "string" &&
  typeof value["password"] === "string" &&
  isStrings(value["urls"]) &&
  typeof value["notes"] === "string";

export const isLoginParent = (value: unknown): value is LoginParent =>
  isObject(value) && typeof value["secret"] === "string" && typeof value["revision"] === "string";

export const isLoginEntry = (value: unknown): value is LoginEntry =>
  isObject(value) &&
  isLoginParent(value) &&
  typeof value["updatedAt"] === "string" &&
  isLogin(value["login"]);

export const isLoginEntries = (value: unknown): value is readonly LoginEntry[] =>
  Array.isArray(value) && value.every((item) => isLoginEntry(item));

export const isSuggestion = (value: unknown): value is Suggestion =>
  isObject(value) &&
  typeof value["secret"] === "string" &&
  typeof value["title"] === "string" &&
  typeof value["username"] === "string" &&
  (value["match"] === "exact" || value["match"] === "site");

export const isSuggestions = (value: unknown): value is readonly Suggestion[] =>
  Array.isArray(value) && value.every((item) => isSuggestion(item));

const isFillTarget = (value: unknown): value is FillTarget =>
  isObject(value) && typeof value["tabId"] === "number" && typeof value["url"] === "string";

export const isPageSuggestions = (value: unknown): value is PageSuggestions | undefined =>
  value === undefined ||
  (isObject(value) && isFillTarget(value["page"]) && isSuggestions(value["suggestions"]));

export const isCredential = (value: unknown): value is Credential =>
  isObject(value) && typeof value["username"] === "string" && typeof value["password"] === "string";

export const isString = (value: unknown): value is string => typeof value === "string";

export const isUndefined = (value: unknown): value is undefined => value === undefined;

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Settles a handler's result into a reply, so errors reach the sender. */
export const settle = async (pending: Promise<unknown>): Promise<Reply<unknown>> => {
  try {
    return { ok: true, value: await pending };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
};
