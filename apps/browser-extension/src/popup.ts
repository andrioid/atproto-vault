/**
 * Toolbar popup (RFC 008). The master password goes straight to the key
 * holder, never through the service worker.
 */
import {
  type BackgroundRequest,
  type KeyHolderRequest,
  isLoginEntries,
  isLoginEntry,
  isReply,
  isString,
  isUndefined,
  isVaultStatus,
  replyValue,
} from "./messages.ts";
import { type VaultClient, mountVaultUi } from "./ui/vault-ui.ts";

const send = async <T>(
  request: BackgroundRequest | KeyHolderRequest,
  isValue: (value: unknown) => value is T,
): Promise<T> => {
  const reply: unknown = await chrome.runtime.sendMessage(request);
  if (!isReply(reply)) {
    throw new Error("No reply");
  }
  return replyValue(reply, isValue);
};

const client: VaultClient = {
  status: () => send({ target: "background", type: "status" }, isVaultStatus),
  signIn: (identifier) => send({ target: "background", type: "signIn", identifier }, isVaultStatus),
  createAccount: (password) =>
    send({ target: "keyHolder", type: "createAccount", password }, isString),
  unlock: (password, secretKey) =>
    send({ target: "keyHolder", type: "unlock", password, secretKey }, isVaultStatus),
  lock: () => send({ target: "background", type: "lock" }, isUndefined),
  listLogins: () => send({ target: "keyHolder", type: "listLogins" }, isLoginEntries),
  saveLogin: (login, parent) =>
    send({ target: "keyHolder", type: "saveLogin", login, parent }, isLoginEntry),
};

const root = document.querySelector<HTMLElement>("#app");
const errorLine = document.querySelector<HTMLElement>("#error");
if (root !== null && errorLine !== null) {
  await mountVaultUi(root, errorLine, client);
}
