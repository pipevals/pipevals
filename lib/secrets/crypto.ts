import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

export class SecretsNotConfiguredError extends Error {
  constructor(reason: string) {
    super(`Secrets are not configured: ${reason}`);
    this.name = "SecretsNotConfiguredError";
  }
}

interface Key {
  version: string;
  bytes: Buffer;
}

function parseKey(variable: string, value: string): Key {
  const bytes = Buffer.from(value, "base64");
  if (bytes.length !== 32) {
    throw new SecretsNotConfiguredError(
      `${variable} must be 32 random bytes, base64-encoded`,
    );
  }
  // The version names the key without revealing it, so a row records which
  // key encrypted it and rotation can tell old rows from new ones.
  const version = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  return { version, bytes };
}

/** The current key and, during a rotation, the previous one. */
export function loadKeys(
  env: Record<string, string | undefined> = process.env,
): {
  current: Key;
  previous: Key | null;
} {
  const current = env.SECRETS_ENCRYPTION_KEY;
  if (!current) {
    throw new SecretsNotConfiguredError("SECRETS_ENCRYPTION_KEY is not set");
  }
  const previous = env.SECRETS_ENCRYPTION_KEY_PREVIOUS;
  return {
    current: parseKey("SECRETS_ENCRYPTION_KEY", current),
    previous: previous
      ? parseKey("SECRETS_ENCRYPTION_KEY_PREVIOUS", previous)
      : null,
  };
}

export interface EncryptedSecret {
  ciphertext: string;
  iv: string;
  keyVersion: string;
}

// Binding the organization and name means a ciphertext copied to another row
// or organization fails to decrypt.
function additionalData(organizationId: string, name: string): Buffer {
  return Buffer.from(JSON.stringify([organizationId, name]));
}

export function encryptSecret(
  organizationId: string,
  name: string,
  value: string,
  keys = loadKeys(),
): EncryptedSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keys.current.bytes, iv);
  cipher.setAAD(additionalData(organizationId, name));
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    keyVersion: keys.current.version,
  };
}

export function decryptSecret(
  organizationId: string,
  name: string,
  secret: EncryptedSecret,
  keys = loadKeys(),
): string {
  const key = [keys.current, keys.previous].find(
    (k) => k?.version === secret.keyVersion,
  );
  if (!key) {
    throw new Error(
      `Secret ${name} was encrypted with a key that is no longer configured`,
    );
  }
  const data = Buffer.from(secret.ciphertext, "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key.bytes,
    Buffer.from(secret.iv, "base64"),
  );
  decipher.setAAD(additionalData(organizationId, name));
  decipher.setAuthTag(data.subarray(data.length - 16));
  try {
    return Buffer.concat([
      decipher.update(data.subarray(0, data.length - 16)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error(`Secret ${name} could not be decrypted`);
  }
}
