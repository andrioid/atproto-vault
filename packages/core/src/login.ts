/**
 * The login item (ITM-01): what a revision of a login secret contains once
 * decrypted. Encoded as JSON inside the revision's ciphertext, so the PDS sees
 * none of it. A deletion (ITM-04) is a revision too, whose content says only
 * that the secret was deleted and when (RFC 005).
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

/** A deletion's content: when its author deleted the secret (client clock). */
export interface DeletionContent {
  readonly deleted: true;
  readonly updatedAt: string;
}

/** What a revision holds once decrypted: a login, or its deletion. */
export type RevisionContent = LoginContent | DeletionContent;

export const encodeDeletion = (updatedAt: string): Uint8Array =>
  utf8Encode(JSON.stringify({ type: "deleted", updatedAt }));

const parseContent = (parsed: unknown): RevisionContent | undefined => {
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("type" in parsed) ||
    !("updatedAt" in parsed) ||
    typeof parsed.updatedAt !== "string"
  ) {
    return undefined;
  }
  if (parsed.type === "deleted") {
    return { deleted: true, updatedAt: parsed.updatedAt };
  }
  return parsed.type === "login" && "login" in parsed && isLogin(parsed.login)
    ? { login: parsed.login, updatedAt: parsed.updatedAt }
    : undefined;
};

/** Parses a decrypted revision. Its signature was already checked. */
export const decodeContent = (bytes: Uint8Array): RevisionContent => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(utf8Decode(bytes));
  } catch {
    throw new IntegrityError("revision content");
  }
  const content = parseContent(parsed);
  if (content === undefined) {
    throw new IntegrityError("revision content");
  }
  return content;
};
