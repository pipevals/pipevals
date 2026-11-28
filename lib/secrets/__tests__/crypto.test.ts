import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import {
  decryptSecret,
  encryptSecret,
  loadKeys,
  SecretsNotConfiguredError,
} from "../crypto";

const keyA = randomBytes(32).toString("base64");
const keyB = randomBytes(32).toString("base64");
const keysA = loadKeys({ SECRETS_ENCRYPTION_KEY: keyA });

describe("secret encryption", () => {
  test("round-trips a value", () => {
    const encrypted = encryptSecret("org-1", "API_KEY", "s3cret ✓", keysA);
    expect(encrypted.ciphertext).not.toContain("s3cret");
    expect(decryptSecret("org-1", "API_KEY", encrypted, keysA)).toBe(
      "s3cret ✓",
    );
  });

  test("uses a fresh IV each time", () => {
    const a = encryptSecret("org-1", "API_KEY", "same", keysA);
    const b = encryptSecret("org-1", "API_KEY", "same", keysA);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  test("a ciphertext moved to another organization or name doesn't decrypt", () => {
    const encrypted = encryptSecret("org-1", "API_KEY", "value", keysA);
    expect(() => decryptSecret("org-2", "API_KEY", encrypted, keysA)).toThrow(
      "Secret API_KEY could not be decrypted",
    );
    expect(() => decryptSecret("org-1", "OTHER", encrypted, keysA)).toThrow(
      "Secret OTHER could not be decrypted",
    );
  });

  test("a tampered ciphertext doesn't decrypt", () => {
    const encrypted = encryptSecret("org-1", "API_KEY", "value", keysA);
    const bytes = Buffer.from(encrypted.ciphertext, "base64");
    bytes[0] ^= 1;
    expect(() =>
      decryptSecret(
        "org-1",
        "API_KEY",
        { ...encrypted, ciphertext: bytes.toString("base64") },
        keysA,
      ),
    ).toThrow("could not be decrypted");
  });

  test("decrypts with the previous key during a rotation", () => {
    const old = encryptSecret("org-1", "API_KEY", "value", keysA);
    const rotated = loadKeys({
      SECRETS_ENCRYPTION_KEY: keyB,
      SECRETS_ENCRYPTION_KEY_PREVIOUS: keyA,
    });
    expect(decryptSecret("org-1", "API_KEY", old, rotated)).toBe("value");
    expect(encryptSecret("org-1", "API_KEY", "value", rotated).keyVersion).toBe(
      rotated.current.version,
    );
    expect(rotated.current.version).not.toBe(keysA.current.version);
  });

  test("a value from a key that is no longer configured is refused", () => {
    const old = encryptSecret("org-1", "API_KEY", "value", keysA);
    const other = loadKeys({ SECRETS_ENCRYPTION_KEY: keyB });
    expect(() => decryptSecret("org-1", "API_KEY", old, other)).toThrow(
      "encrypted with a key that is no longer configured",
    );
  });

  test("the key version doesn't reveal the key", () => {
    expect(keysA.current.version).toMatch(/^[0-9a-f]{16}$/);
    expect(keyA).not.toContain(keysA.current.version);
  });
});

describe("loadKeys", () => {
  test("requires SECRETS_ENCRYPTION_KEY", () => {
    expect(() => loadKeys({})).toThrow(SecretsNotConfiguredError);
    expect(() => loadKeys({})).toThrow("SECRETS_ENCRYPTION_KEY is not set");
  });

  test("requires 32 bytes", () => {
    expect(() =>
      loadKeys({ SECRETS_ENCRYPTION_KEY: randomBytes(16).toString("base64") }),
    ).toThrow("SECRETS_ENCRYPTION_KEY must be 32 random bytes, base64-encoded");
    expect(() =>
      loadKeys({
        SECRETS_ENCRYPTION_KEY: keyA,
        SECRETS_ENCRYPTION_KEY_PREVIOUS: "short",
      }),
    ).toThrow("SECRETS_ENCRYPTION_KEY_PREVIOUS must be 32 random bytes");
  });
});
