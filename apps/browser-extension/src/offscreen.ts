/**
 * Chromium key holder: the offscreen document that keeps the unlocked vault
 * keys and the ATProto session in memory (RFC 008, SEC-07). Closing it locks
 * the vault. Firefox has no offscreen API; its design (storage.session) is
 * not built yet.
 */
import { randomBytes } from "@atproto-vault/adapter-web";
import {
  type AccountDeps,
  type OpenVault,
  type UnlockedAccount,
  type VaultDeps,
  cachedKeyStoreRepository,
  createAccount,
  formatSecretKey,
  listLogins,
  openPersonalVault,
  parseSecretKey,
  saveLogin,
  unlockAccount,
} from "@atproto-vault/core";
import { experimental0 } from "@atproto-vault/crypto";
import {
  type PdsSession,
  createOAuth,
  spacesKeyStoreRepository,
  spacesVaultRepository,
} from "@atproto-vault/atproto";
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
import { SealedSessionStorage, keyStoreCache, lastDid, secretKeys } from "./vault-storage.ts";

const sessions = new SealedSessionStorage();
const oauth = createOAuth({
  clientId: config.clientId,
  // What chrome.identity.getRedirectURL() returns; offscreen documents can't
  // call chrome.identity themselves.
  redirectUri: `https://${chrome.runtime.id}.chromiumapp.org/`,
  plcUrl: config.plcUrl,
  handleResolverUrl: config.handleResolverUrl,
  sessions,
  allowHttpForDevelopment: config.allowHttpForDevelopment,
});

interface State {
  did: string | undefined;
  pds: PdsSession | undefined;
  account: UnlockedAccount | undefined;
  vault: OpenVault | undefined;
}
const state: State = { did: undefined, pds: undefined, account: undefined, vault: undefined };

const deps = (): AccountDeps => ({
  suites: [experimental0],
  keyStores: cachedKeyStoreRepository(
    keyStoreCache,
    state.pds === undefined ? undefined : spacesKeyStoreRepository(state.pds),
  ),
});

const vaultDeps = (pds: PdsSession): VaultDeps => ({
  suites: [experimental0],
  vaults: spacesVaultRepository(pds),
  randomBytes,
});

/** Opens the personal vault, creating it on first use (RFC 008). */
const openVault = async (): Promise<{ deps: VaultDeps; vault: OpenVault }> => {
  const { pds, account } = state;
  if (account === undefined) {
    throw new Error("Unlock first");
  }
  if (pds === undefined) {
    throw new Error("Offline: connect to your PDS to see your logins");
  }
  const repository = vaultDeps(pds);
  state.vault ??= await openPersonalVault(repository, pds.did, account);
  return { deps: repository, vault: state.vault };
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
  if (state.pds === undefined) {
    try {
      state.pds = await oauth.restore(did);
    } catch {
      // Restoring the sealed session is for sync; offline is fine (SYN-01).
    }
  }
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
    await openVault();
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
    return status();
  },

  listLogins: async () => {
    const { deps: opened, vault } = await openVault();
    return listLogins(opened, vault);
  },

  suggestions: async (request: Extract<KeyHolderRequest, { type: "suggestions" }>) => {
    const { deps: opened, vault } = await openVault();
    return suggestionsFor(await listLogins(opened, vault), request.url);
  },

  /** Releases a credential only for a page its saved URLs match (BEX-01). */
  credentialForFill: async (request: Extract<KeyHolderRequest, { type: "credentialForFill" }>) => {
    const { deps: opened, vault } = await openVault();
    const entry = (await listLogins(opened, vault)).find((item) => item.secret === request.secret);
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
    const { deps: opened, vault } = await openVault();
    return saveLogin(opened, vault, request.login, request.parent);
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
    case "saveLogin": {
      return handlers.saveLogin(request);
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
