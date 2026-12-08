/**
 * Background context: a service worker on Chromium, a non-persistent
 * background script on Firefox (RFC 008).
 *
 * It holds no keys or secrets. It relays messages to the key holder, starts
 * the ATProto authorization flow and runs auto-lock. Chromium can stop it at
 * any time and Firefox unloads it when idle, so every listener is registered
 * synchronously at the top level and no state lives in module variables.
 */

/** The fixed auto-lock idle period, in seconds (RFC 003, BEX-03). */
const AUTO_LOCK_IDLE_SECONDS = 15 * 60;

chrome.idle.setDetectionInterval(AUTO_LOCK_IDLE_SECONDS);
