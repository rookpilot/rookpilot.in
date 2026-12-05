import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { googleEnv } from "./env";

// AES-256-GCM: the auth tag means a changed or swapped value fails to decrypt instead of
// turning into garbage. Stored as "v1.<iv>.<tag>.<ciphertext>", each part base64url.

const VERSION = "v1";

function key(): Buffer {
  const key = Buffer.from(googleEnv().tokenKey, "base64");
  if (key.length !== 32) throw new Error("GOOGLE_TOKEN_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32).");
  return key;
}

export function encryptToken(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), data.toString("base64url")].join(".");
}

/** Throws if the value was changed or encrypted with another key. */
export function decryptToken(stored: string): string {
  const [version, iv, tag, data] = stored.split(".");
  if (version !== VERSION || !iv || !tag || data === undefined) throw new Error("Not an encrypted Google token");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
