import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Encryption at rest for Commerce inbox documents: AES-256-GCM from Node's own
 * crypto library, one random 96-bit nonce per write. Nothing here is a new
 * primitive. Kept free of `server-only` so it can be tested directly.
 *
 * PPV_INBOX_ENCRYPTION_KEYS is a server-only secret: `id:base64key[,id:base64key]`.
 * The first key writes; every listed key can read. Rotation puts a new key in
 * front, re-encrypts, and only then drops the old one.
 */

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

export type InboxCryptoErrorCode =
  | "KEYRING_MISSING"
  | "KEYRING_INVALID"
  | "KEY_UNKNOWN"
  | "INTEGRITY_FAILURE";

/** Never carries key material, plaintext, or the underlying error text. */
export class InboxCryptoError extends Error {
  readonly code: InboxCryptoErrorCode;
  constructor(code: InboxCryptoErrorCode) {
    super(code);
    this.name = "InboxCryptoError";
    this.code = code;
  }
}

export type InboxKeyring = Readonly<{
  activeKeyId: string;
  keys: ReadonlyMap<string, Buffer>;
}>;

export type SealedText = Readonly<{
  algorithm: typeof ALGORITHM;
  keyId: string;
  nonce: string;
  tag: string;
  data: string;
}>;

function decodeBase64(value: unknown) {
  if (typeof value !== "string") return null;
  const bytes = Buffer.from(value, "base64");
  // Buffer.from ignores what it cannot read, so only accept an exact round trip.
  return bytes.toString("base64") === value ? bytes : null;
}

export function readInboxKeyring(value: string | undefined): InboxKeyring {
  const source = value?.trim();
  if (!source) throw new InboxCryptoError("KEYRING_MISSING");

  const keys = new Map<string, Buffer>();
  let activeKeyId: string | null = null;
  for (const entry of source.split(",")) {
    const separator = entry.indexOf(":");
    const keyId = entry.slice(0, separator).trim();
    const key = decodeBase64(entry.slice(separator + 1).trim());
    if (
      separator < 1 ||
      !KEY_ID.test(keyId) ||
      keys.has(keyId) ||
      key?.length !== KEY_BYTES ||
      key.every((byte) => byte === key[0]) ||
      // A typed passphrase, not random bytes.
      key.every((byte) => byte >= 0x20 && byte <= 0x7e) ||
      // The same key under a new name would make a rotation change nothing.
      [...keys.values()].some((other) => other.equals(key))
    ) {
      throw new InboxCryptoError("KEYRING_INVALID");
    }
    keys.set(keyId, key);
    activeKeyId ??= keyId;
  }
  if (!activeKeyId) throw new InboxCryptoError("KEYRING_INVALID");
  return { activeKeyId, keys };
}

function associatedData(keyId: string, context: string) {
  return Buffer.from(JSON.stringify([ALGORITHM, keyId, context]), "utf8");
}

/** `context` is authenticated, not encrypted: opening needs the identical value. */
export function sealText(
  keyring: InboxKeyring,
  text: string,
  context: string,
): SealedText {
  const keyId = keyring.activeKeyId;
  const key = keyring.keys.get(keyId);
  if (!key) throw new InboxCryptoError("KEYRING_INVALID");
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, nonce, {
    authTagLength: TAG_BYTES,
  });
  cipher.setAAD(associatedData(keyId, context));
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return {
    algorithm: ALGORITHM,
    keyId,
    nonce: nonce.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  };
}

export function openText(
  keyring: InboxKeyring,
  sealed: SealedText,
  context: string,
): string {
  if (!sealed || typeof sealed !== "object" || sealed.algorithm !== ALGORITHM) {
    throw new InboxCryptoError("INTEGRITY_FAILURE");
  }
  const key = keyring.keys.get(sealed.keyId);
  if (!key) throw new InboxCryptoError("KEY_UNKNOWN");
  const nonce = decodeBase64(sealed.nonce);
  const tag = decodeBase64(sealed.tag);
  const data = decodeBase64(sealed.data);
  // The length checks matter: GCM would otherwise accept a shortened tag.
  if (nonce?.length !== NONCE_BYTES || tag?.length !== TAG_BYTES || !data) {
    throw new InboxCryptoError("INTEGRITY_FAILURE");
  }
  try {
    const decipher = createDecipheriv(ALGORITHM, key, nonce, {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(associatedData(sealed.keyId, context));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString(
      "utf8",
    );
  } catch {
    throw new InboxCryptoError("INTEGRITY_FAILURE");
  }
}
