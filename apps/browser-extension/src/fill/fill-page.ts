/**
 * The function injected into a page to fill a login (RFC 008, BEX-01). The
 * browser serializes it, so it must not use anything outside its own body,
 * not even helper functions. It runs in the extension's isolated world, not
 * in the page's scripts, so assigning `value` uses the native setter even if
 * the page patched it.
 */

export type FillOutcome = "filled" | "no-fields" | "changed" | "opaque";

export const fillPage = (username: string, password: string, expectedHref: string): FillOutcome => {
  // The document must still be the one the user chose, at the same URL.
  if (location.href !== expectedHref) {
    return "changed";
  }
  // Sandboxed and opaque-origin documents are never filled.
  if (self.origin === "null") {
    return "opaque";
  }
  let passwordField: HTMLInputElement | undefined;
  for (const input of document.querySelectorAll<HTMLInputElement>("input[type=password]")) {
    if (!input.disabled && !input.readOnly && input.getClientRects().length > 0) {
      passwordField = input;
      break;
    }
  }
  // Username: the last text field before the password field (else the first).
  let usernameField: HTMLInputElement | undefined;
  const scope = passwordField?.form ?? document;
  for (const input of scope.querySelectorAll<HTMLInputElement>(
    "input[autocomplete~=username], input[type=email], input[type=text], input:not([type])",
  )) {
    const usable = !input.disabled && !input.readOnly && input.getClientRects().length > 0;
    const before =
      passwordField === undefined ||
      (input.compareDocumentPosition(passwordField) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    if (usable && before) {
      usernameField = input;
      if (passwordField === undefined) {
        break;
      }
    }
  }
  if (passwordField === undefined && usernameField === undefined) {
    return "no-fields";
  }
  // The isolated world's setter is the native one; events notify frameworks.
  const fills: [HTMLInputElement | undefined, string][] = [
    [username === "" ? undefined : usernameField, username],
    [passwordField, password],
  ];
  for (const [input, value] of fills) {
    if (input !== undefined) {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
  return "filled";
};
