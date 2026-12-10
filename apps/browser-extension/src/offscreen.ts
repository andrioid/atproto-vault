/**
 * Chromium key holder: the offscreen document that keeps the unlocked vault
 * keys and the ATProto session in memory (RFC 008, SEC-07). Closing it locks
 * the vault. Firefox has no offscreen API; its design (storage.session) is
 * not built yet.
 */
import {
  type AccountDeps,
  type UnlockedAccount,
  cachedKeyStoreRepository,
  createAccount,
  deleteLogin,
  formatSecretKey,
  parseSecretKey,
  saveLogin,
  unlockAccount,
} from "@atproto-vault/core";
import { experimental0 } from "@atproto-vault/crypto";
import { type PdsSession, createOAuth, spacesKeyStoreRepository } from "@atproto-vault/atproto";
import { config } from "./config.ts";
import { matchKind, suggestionsFor } from "./fill/match.ts";
import {
  BACKGROUND_ONLY,
  type KeyHolderRequest,
  type MessageListener,
  type VaultStatus,
  addMessageListener,
  isKeyHolderRequest,
  isLogin,
  isLoginParent,
  isTrustedSender,
  settle,
} from "./messages.ts";
import { VaultSession } from "./vault-session.ts";
import { SealedSessionStorage, keyStoreCache, lastDid, secretKeys } from "./vault-storage.ts";

/** How long opening the popup waits for a sync before showing the cache. */
const POPUP_SYNC_WAIT_MS = 3000;

const sessions = new SealedSessionStorage();
const oauth = createOAuth({
  clientId: config.clientId,
  // What chrome.identity.getRedirectURL() returns; offscreen documents can't
  // call chrome.identity themselves.
  redirectUri: `https://${chrome.runtime.id}.chromiumapp.org/`,
  plcUrl: config.plcUrl,
  handles: config.handles,
  sessions,
  allowHttpForDevelopment: config.allowHttpForDevelopment,
});

interface State {
  did: string | undefined;
  pds: PdsSession | undefined;
  account: UnlockedAccount | undefined;
  vault: VaultSession | undefined;
}
const state: State = { did: undefined, pds: undefined, account: undefined, vault: undefined };

const deps = (): AccountDeps => ({
  suites: [experimental0],
  keyStores: cachedKeyStoreRepository(
    keyStoreCache,
    state.pds === undefined ? undefined : spacesKeyStoreRepository(state.pds),
  ),
});

/** Restores the sealed OAuth session if there is none yet; offline is fine. */
const connect = async (): Promise<PdsSession | undefined> => {
  if (state.pds === undefined && state.did !== undefined && state.account !== undefined) {
    try {
      state.pds = await oauth.restore(state.did);
    } catch {
      // Offline, or the session expired: the vault works from the cache (SYN-01).
    }
  }
  return state.pds;
};

/** The unlocked vault session. */
const vaultSession = (): VaultSession => {
  if (state.vault === undefined) {
    throw new Error("Unlock first");
  }
  return state.vault;
};

const currentDid = async (): Promise<string | undefined> => {
  state.did ??= await lastDid.get();
  return state.did;
};

const status = async (): Promise<VaultStatus> => {
  const did = await currentDid();
  return {
    did,
    signedIn: state.pds !== undefined,
    hasAccount: did !== undefined && (await deps().keyStores.get(did)) !== undefined,
    hasSecretKey: did !== undefined && (await secretKeys.get(did)) !== undefined,
    unlocked: state.account !== undefined,
    sync: await state.vault?.status(),
  };
};

const requireDid = async (): Promise<string> => {
  const did = await currentDid();
  if (did === undefined) {
    throw new Error("Sign in first");
  }
  return did;
};

const onUnlocked = async (did: string, account: UnlockedAccount): Promise<void> => {
  state.account = account;
  await sessions.attach({ suite: account.suite, localKey: account.unlocked.localKey, did });
  state.vault = new VaultSession(did, account, { current: () => state.pds, connect });
  await connect();
};

const handlers = {
  status,

  beginSignIn: (request: Extract<KeyHolderRequest, { type: "beginSignIn" }>) =>
    oauth.beginSignIn(request.identifier),

  finishSignIn: async (request: Extract<KeyHolderRequest, { type: "finishSignIn" }>) => {
    const pds = await oauth.finishSignIn(request.redirectUrl);
    state.pds = pds;
    state.did = pds.did;
    await lastDid.set(pds.did);
    return status();
  },

  createAccount: async (request: Extract<KeyHolderRequest, { type: "createAccount" }>) => {
    const did = await requireDid();
    const created = await createAccount(deps(), did, request.password);
    await secretKeys.set(did, created.secretKey);
    await onUnlocked(did, { unlocked: created.unlocked, suite: created.suite });
    // The first vault comes with the account (RFC 008).
    await vaultSession().vault();
    void vaultSession().sync();
    return formatSecretKey(created.secretKey);
  },

  unlock: async (request: Extract<KeyHolderRequest, { type: "unlock" }>) => {
    const did = await requireDid();
    const secretKey =
      request.secretKey === undefined
        ? await secretKeys.get(did)
        : parseSecretKey(request.secretKey);
    if (secretKey === undefined) {
      throw new Error("Enter your secret key");
    }
    const account = await unlockAccount(deps(), did, { password: request.password, secretKey });
    await secretKeys.set(did, secretKey);
    await onUnlocked(did, account);
    void vaultSession().sync();
    return status();
  },

  /** Opening the popup syncs first, briefly, then reads the cache. */
  listLogins: async () => {
    await vaultSession().syncWithin(POPUP_SYNC_WAIT_MS);
    return vaultSession().logins();
  },

  sync: () => vaultSession().sync(),

  suggestions: async (request: Extract<KeyHolderRequest, { type: "suggestions" }>) => {
    return suggestionsFor(await vaultSession().logins(), request.url);
  },

  /** Releases a credential only for a page its saved URLs match (BEX-01). */
  credentialForFill: async (request: Extract<KeyHolderRequest, { type: "credentialForFill" }>) => {
    const entry = (await vaultSession().logins()).find((item) => item.secret === request.secret);
    if (
      entry === undefined ||
      !entry.login.urls.some((url) => matchKind(url, request.url) !== undefined)
    ) {
      throw new Error("That login isn't saved for this site");
    }
    return { username: entry.login.username, password: entry.login.password };
  },

  saveLogin: async (request: Extract<KeyHolderRequest, { type: "saveLogin" }>) => {
    if (
      !isLogin(request.login) ||
      !(request.parent === undefined || isLoginParent(request.parent))
    ) {
      throw new Error("Malformed login");
    }
    const session = vaultSession();
    const saved = await saveLogin(
      session.deps(),
      await session.vault(),
      request.login,
      request.parent,
    );
    void session.sync();
    return saved;
  },

  deleteLogin: async (request: Extract<KeyHolderRequest, { type: "deleteLogin" }>) => {
    if (!isLoginParent(request.parent)) {
      throw new Error("Malformed login");
    }
    const session = vaultSession();
    await deleteLogin(session.deps(), await session.vault(), request.parent);
    void session.sync();
  },
};

const handle = (request: KeyHolderRequest): Promise<unknown> => {
  switch (request.type) {
    case "status": {
      return handlers.status();
    }
    case "beginSignIn": {
      return handlers.beginSignIn(request);
    }
    case "finishSignIn": {
      return handlers.finishSignIn(request);
    }
    case "createAccount": {
      return handlers.createAccount(request);
    }
    case "unlock": {
      return handlers.unlock(request);
    }
    case "listLogins": {
      return handlers.listLogins();
    }
    case "sync": {
      return handlers.sync();
    }
    case "saveLogin": {
      return handlers.saveLogin(request);
    }
    case "deleteLogin": {
      return handlers.deleteLogin(request);
    }
    case "suggestions": {
      return handlers.suggestions(request);
    }
    case "credentialForFill": {
      return handlers.credentialForFill(request);
    }
    default: {
      // `isKeyHolderRequest` checks only that `type` is a string.
      return Promise.resolve();
    }
  }
};

const onMessage: MessageListener = (message, sender, sendResponse) => {
  if (!isKeyHolderRequest(message)) {
    return false;
  }
  const allowed = BACKGROUND_ONLY.has(message.type)
    ? ["background.js"]
    : ["background.js", "popup.html"];
  if (!isTrustedSender(sender, allowed)) {
    sendResponse({ ok: false, error: "Untrusted sender" });
    return false;
  }
  void settle(handle(message)).then(sendResponse);
  return true;
};
addMessageListener(onMessage);
