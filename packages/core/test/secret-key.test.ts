import { describe, expect, test } from "vitest";
import { SecretKeyFormatError, formatSecretKey, parseSecretKey } from "../src/index.ts";

const key = Uint8Array.from({ length: 32 }, (_, index) => index * 7);

describe("UNL-01: the secret key can be shown and typed back in", () => {
  test("round-trips through its display form", () => {
    const shown = formatSecretKey(key);
    expect(shown).toMatch(/^(?:[A-Z2-7]{4}-){12}[A-Z2-7]{4}$/u);
    expect(parseSecretKey(shown)).toEqual(key);
  });

  test("accepts lower case, spaces and look-alike digits", () => {
    const typed = formatSecretKey(key)
      .toLowerCase()
      .replaceAll("-", " ")
      .replaceAll("o", "0")
      .replaceAll("i", "1");
    expect(parseSecretKey(typed)).toEqual(key);
  });

  test("rejects a key that is too short or has invalid characters", () => {
    expect(() => parseSecretKey("ABCD-EFGH")).toThrow(SecretKeyFormatError);
    expect(() => parseSecretKey(`${formatSecretKey(key)}!`)).toThrow(SecretKeyFormatError);
  });
});
