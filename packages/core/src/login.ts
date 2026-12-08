/**
 * The login item (ITM-01): what a revision of a login secret contains once
 * decrypted. Encoded as JSON inside the revision's ciphertext, so the PDS sees
 * none of it.
 */
import { utf8Decode, utf8Encode } from "./encoding.ts";
import { IntegrityError } from "./errors/integrity-error.ts";

export interface Login {
  readonly title: string;
  readonly username: string;
  readonly password: string;
  readonly urls: readonly string[];
  readonly notes: string;
}

/** A login's content and when its author saved it (client clock). */
export interface LoginContent {
  readonly login: Login;
  readonly updatedAt: string;
}

const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isLogin = (value: unknown): value is Login =>
  typeof value === "object" &&
  value !== null &&
  "title" in value &&
  typeof value.title === "string" &&
  "username" in value &&
  typeof value.username === "string" &&
  "password" in value &&
  typeof value.password === "string" &&
  "urls" in value &&
  isStringArray(value.urls) &&
  "notes" in value &&
  typeof value.notes === "string";

export const encodeLogin = (content: LoginContent): Uint8Array =>
  utf8Encode(
    JSON.stringify({
      type: "login",
      updatedAt: content.updatedAt,
      login: {
        title: content.login.title,
        username: content.login.username,
        password: content.login.password,
        urls: content.login.urls,
        notes: content.login.notes,
      },
    }),
  );

/** Parses a decrypted login. Its signature was already checked. */
export const decodeLogin = (bytes: Uint8Array): LoginContent => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(utf8Decode(bytes));
  } catch {
    throw new IntegrityError("login content");
  }
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("type" in parsed) ||
    parsed.type !== "login" ||
    !("updatedAt" in parsed) ||
    typeof parsed.updatedAt !== "string" ||
    !("login" in parsed) ||
    !isLogin(parsed.login)
  ) {
    throw new IntegrityError("login content");
  }
  return { login: parsed.login, updatedAt: parsed.updatedAt };
};
